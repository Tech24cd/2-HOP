const fs = require("fs");
const path = require("path");
const { Mission, Comment, Document, Affectation, User } = require("../models");
const { Op } = require("sequelize");

// ------------------------------
// Récupérer les missions pour l'utilisateur connecté (prestataire, admin, etc.)
exports.getAllMissions = async (req, res) => {
  const userId = req.user.id;
  const userRole = req.user.role; // Vérifie que ce champ est bien dans le token
  const status = req.query.status;
  const limit = parseInt(req.query.limit) || 20;
  const offset = parseInt(req.query.offset) || 0;

  try {
    // Préparer la clause WHERE selon le rôle
    const whereClause = {
      ...(status && { status }),
    };

    // Récupérer selon le rôle
    if (userRole === "prestataire") {
      // Prestataire ne voit que ses missions
      whereClause.prestataireId = userId;
    } else if (userRole === "admin") {
      // Admin voit tout (pas de filtre supplémentaire)
    } else {
      // Rôle non autorisé pour cette lecture
      return res.status(403).json({ message: "Accès refusé." });
    }

    const missions = await Mission.findAll({
      where: whereClause,
      include: [
        { model: Comment },
        { model: Document, as: "Documents" },
        {
          model: User,
          as: "intervenant1",
          attributes: ["id", "nom", "email", "telephone"],
        },
        {
          model: User,
          as: "intervenant2",
          attributes: ["id", "nom", "email", "telephone"],
        },
      ],
      order: [["setupDateTime", "ASC"]],
      limit,
      offset,
    });

    res.json(missions);
  } catch (error) {
    console.error("Erreur récupération missions :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// Récupérer toutes les missions pour l'admin (sans restriction)
// mission.controller.js
exports.getAllMissionsAdmin = async (req, res) => {
  try {
    const missions = await Mission.findAll({
      include: [
        { model: Comment },
        { model: Document, as: "Documents" },
        { model: Affectation, required: false },
        {
          model: User,
          as: "prestataire",
          attributes: ["id", "nom", "email", "telephone"],
        },
        {
          model: User,
          as: "intervenant1",
          attributes: ["id", "nom", "email", "telephone"],
        },
        {
          model: User,
          as: "intervenant2",
          attributes: ["id", "nom", "email", "telephone"],
        },
      ],
      order: [["setupDateTime", "ASC"]],
    });
    res.json(missions);
  } catch (error) {
    console.error("Erreur récupération missions (admin) :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// Récupérer toutes les missions pour le prestataire connecté
exports.getAllMissionsPrestataire = async (req, res) => {
  try {
    console.log("Données utilisateur du token : ", req.user);
    if (req.user.role !== "prestataire") {
      return res.status(403).json({ message: "Accès non autorisé" });
    }

    const prestataireId = req.user.id;
    console.log("Filtre par prestataireId :", prestataireId);
    // Vérifie dans la DB si cet ID correspond à certaines missions
    const missions = await Mission.findAll({
      where: { prestataireId },
      include: [
        { model: Comment },
        { model: Document, as: "Documents" },
        { model: Affectation, required: false },
        {
          model: User,
          as: "intervenant1",
          attributes: ["id", "nom", "email", "telephone"],
        },
        {
          model: User,
          as: "intervenant2",
          attributes: ["id", "nom", "email", "telephone"],
        },
      ],
      order: [["setupDateTime", "ASC"]],
    });
    console.log("Nombre de missions trouvées :", missions.length);
    res.json(missions);
  } catch (err) {
    console.error("Erreur dans getAllMissionsPrestataire : ", err);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// ------------------------------
// Création d'une mission
exports.createMission = async (req, res) => {
  try {
    const {
      title,
      description,
      city,
      address,
      setupDateTime,
      teardownDateTime,
      contactName,
      contactPhone,
      status,
      intervenant1Id,
      intervenant2Id,
      transporteur,
      prestataireId: prestataireIdInput,
    } = req.body;

    if (!title || !setupDateTime || !contactName) {
      return res.status(400).json({ message: "Champs requis manquants" });
    }

    const userRole = req.user.role;
    const userId = req.user.id;

    // Déterminer le prestataire
    let prestataireId;
    if (userRole === "prestataire") {
      prestataireId = userId; // L'utilisateur connecté est le prestataire
    } else if (userRole === "admin") {
      prestataireId = prestataireIdInput || null; // Admin peut définir ou non
    } else {
      prestataireId = null;
    }

    const mission = await Mission.create({
      title,
      description,
      city,
      address,
      setupDateTime,
      teardownDateTime,
      contactName,
      contactPhone,
      status,
      intervenant1Id,
      intervenant2Id,
      transporteur,
      prestataireId,
    });

    // Gestion fichiers uploadés
    const files = req.files;
    if (files && files.length > 0) {
      for (const file of files) {
        await Document.create({
          missionId: mission.id,
          filename: file.originalname,
          path: file.path,
        });
      }
    }

    const missionComplete = await Mission.findByPk(mission.id, {
      include: [
        { model: Document, as: "Documents" },
        { model: Comment },
        {
          model: User,
          as: "intervenant1",
          attributes: ["id", "nom", "email", "telephone"],
        },
        {
          model: User,
          as: "intervenant2",
          attributes: ["id", "nom", "email", "telephone"],
        },
      ],
    });

    res.status(201).json(missionComplete);
  } catch (error) {
    console.error("Erreur création mission : ", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// ------------------------------
// Mise à jour d'une mission
exports.updateMission = async (req, res) => {
  try {
    const mission = await Mission.findByPk(req.params.id);
    if (!mission) return res.sendStatus(404);

    const {
      title,
      description,
      city,
      address,
      setupDateTime,
      teardownDateTime,
      contactName,
      contactPhone,
      status,
      intervenant1Id,
      intervenant2Id,
      transporteur,
      prestataireId, // possibilité de changer le prestataire
    } = req.body;

    // MàJ des champs si présents
    if (title !== undefined) mission.title = title;
    if (description !== undefined) mission.description = description;
    if (city !== undefined) mission.city = city;
    if (address !== undefined) mission.address = address;
    if (setupDateTime !== undefined) mission.setupDateTime = setupDateTime;
    if (teardownDateTime !== undefined)
      mission.teardownDateTime = teardownDateTime;
    if (contactName !== undefined) mission.contactName = contactName;
    if (contactPhone !== undefined) mission.contactPhone = contactPhone;
    if (status !== undefined) mission.status = status;
    if (intervenant1Id !== undefined) mission.intervenant1Id = intervenant1Id;
    if (intervenant2Id !== undefined) mission.intervenant2Id = intervenant2Id;
    if (transporteur !== undefined) mission.transporteur = transporteur;
    if (prestataireId !== undefined) mission.prestataireId = prestataireId;

    await mission.save();

    // Gestion fichiers uploadés
    const files = req.files;
    if (files && files.length > 0) {
      for (const file of files) {
        await Document.create({
          missionId: mission.id,
          filename: file.originalname,
          path: file.path,
        });
      }
    }

    const missionComplete = await Mission.findByPk(mission.id, {
      include: [
        { model: Document, as: "Documents" },
        { model: Comment },
        {
          model: User,
          as: "intervenant1",
          attributes: ["id", "nom", "email", "telephone"],
        },
        {
          model: User,
          as: "intervenant2",
          attributes: ["id", "nom", "email", "telephone"],
        },
      ],
    });

    res.json(missionComplete);
  } catch (error) {
    console.error("Erreur mise à jour mission :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// Mise à jour du statut
exports.updateStatus = async (req, res) => {
  try {
    const mission = await Mission.findByPk(req.params.id);
    if (!mission) return res.sendStatus(404);

    mission.status = req.body.status;
    await mission.save();

    res.json(mission);
  } catch (error) {
    console.error("Erreur mise à jour status :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// Ajouter un commentaire
exports.addComment = async (req, res) => {
  const { missionId } = req.params;
  const { content } = req.body;

  if (!content) {
    return res.status(400).json({ message: "Contenu du commentaire requis" });
  }

  try {
    const comment = await Comment.create({
      content,
      author: req.user.name,
      date: new Date(),
      MissionId: missionId,
    });
    res.status(201).json(comment);
  } catch (error) {
    console.error("Erreur ajout commentaire :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// Supprimer un commentaire
exports.deleteComment = async (req, res) => {
  try {
    const comment = await Comment.findByPk(req.params.commentId);
    if (!comment) return res.sendStatus(404);
    if (comment.author !== req.user.name) return res.sendStatus(403);

    await comment.destroy();
    res.sendStatus(204);
  } catch (error) {
    console.error("Erreur suppression commentaire :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// Ajouter un document (upload fichier)
exports.addDocument = async (req, res) => {
  const { missionId } = req.params;
  const files = req.files || (req.file ? [req.file] : []);

  if (!files || files.length === 0) {
    return res.status(400).json({ message: "Aucun fichier envoyé" });
  }

  try {
    const createdDocs = [];

    for (const file of files) {
      const document = await Document.create({
        filename: file.originalname,
        path: file.path,
        missionId,
      });
      createdDocs.push(document);
    }

    res
      .status(201)
      .json(createdDocs.length === 1 ? createdDocs[0] : createdDocs);
  } catch (error) {
    console.error("Erreur ajout document(s) :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};

// Supprimer un document
exports.deleteDocument = async (req, res) => {
  try {
    const doc = await Document.findByPk(req.params.docId);
    if (!doc) return res.sendStatus(404);

    const filePath = path.join(
      __dirname,
      "..",
      "uploads",
      path.basename(doc.path || doc.url)
    );

    fs.unlink(filePath, async (err) => {
      if (err) console.warn("Erreur suppression fichier :", err.message);
      await doc.destroy();
      res.sendStatus(204);
    });
  } catch (error) {
    console.error("Erreur suppression document :", error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};
